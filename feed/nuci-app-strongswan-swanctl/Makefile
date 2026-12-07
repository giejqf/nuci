# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=strongswan-swanctl
NUCI_APP_TITLE:=NuCI app: strongSwan IPsec (swanctl)
NUCI_APP_DEPENDS:=+strongswan-swanctl +swanmon
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
