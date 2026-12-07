# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=ser2net
NUCI_APP_TITLE:=NuCI app: ser2net serial-to-network proxy
NUCI_APP_DEPENDS:=+ser2net
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
