# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=rp-pppoe-server
NUCI_APP_TITLE:=NuCI app: Roaring Penguin PPPoE Server & Relay
NUCI_APP_DEPENDS:=+rp-pppoe-server
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
